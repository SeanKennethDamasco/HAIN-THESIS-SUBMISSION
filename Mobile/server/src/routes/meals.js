import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import { areCanonicalIngredientsSame, canonicalIngredientName, normalizeIngredients } from "../utils/recipeIngredients.js";
import { createTtlCache } from "../utils/ttlCache.js";
import { foodSearchKeySql, foodSearchPattern } from "../utils/foodSearch.js";
import { isStandardMealType, recipeSupportsMealType } from "../utils/mealTypes.js";
import { hasWordOverlap, isSameIngredient } from "../utils/ingredientMatch.js";
import {
  recipeAllergenConflicts,
  userAllergenFilterValues,
  wordMatchedAllergens,
} from "../utils/allergens.js";
import { formatCookingTimeDisplay } from "../utils/recipeFormat.js";
import { ingredientsFitDiet, meetsDiets, tagOnlyDiets, verifiedDietaryTags } from "../utils/dietTags.js";
import {
  hasMatchableInterests,
  interestCuisineValues,
  interestMatches,
  loadFoodProfile,
  normalizedCuisine,
  recipeProfileConflicts,
} from "../utils/foodProfile.js";
import { TAGALOG_TO_ENGLISH } from "../utils/tagalogIngredients.js";
import {
  PINECONE_MAX_TOP_K,
  embeddingCacheKey,
  getCachedEmbedding,
  mergeRecipesById,
  searchRecipesPinecone,
} from "../services/recipeSearch.js";
import {
  CATEGORY_WEIGHT,
  buildAiCandidates,
  composeFinalSuggestions,
  isFilipinoDish,
  isInterestDish,
  preferredRule,
  rankByRelevance,
  uniqueSuggestionsByName,
} from "../services/suggestionRanking.js";
import { persistMealSuggestions, selectSuggestionsWithAi } from "../services/mealSuggestions.js";
import {
  getUserTier,
  getLimits,
  checkWeeklyLimit,
  checkDistinctLimit,
  trackUsage,
} from "../utils/subscriptionLimits.js";

const router = Router();

// A user with Interests gets at least this many dishes that fit them.
const MIN_INTEREST_DISHES = 5;

router.use(authMiddleware);

/**
 * The meal suggestion engine (RAG): embeds the ingredients, searches
 * Pinecone with allergen/diet filters, matches pantry items, removes dishes
 * with the user's allergens or disliked foods, ranks them, and lets the HAIN
 * meal agent pick and describe the final list.
 *
 * Shared by POST /meals/suggest (a signed-in user's pantry and profile) and
 * the Meal Test Lab (routes/evalLab.js), which passes test inputs directly,
 * so tests run exactly the code the app uses.
 */
export async function generateMealSuggestions({
  ingredientNames,
  ingredientCategoryByName = new Map(),
  dietaryRestrictions = [],
  dislikedFoods = [],
  allergens = [],
  interests = [],
  // Settings → Meal Suggestions. Off (default): dishes with the user's
  // allergens / disliked foods are left out. On: they're kept, marked
  // (allergen_warning / disliked_warning) and put at the bottom.
  showAllergenDishes = false,
  showDislikedDishes = false,
  region = null,
  mealType = null,
  excludeNames = new Set(),
  cacheKeyPrefix = "pantry",
}) {
  // Interests (Settings → Interests: "Japanese", "Ilocano", "Quick & Easy
  // Meals"…) decide which dishes come FIRST — see steps 3, 6 and the final
  // list. Diet, allergens and dislikes still filter every dish.
  const userInterests = (Array.isArray(interests) ? interests : [])
    .map((i) => String(i).trim())
    .filter(Boolean);
  const useInterests = hasMatchableInterests(userInterests);
  const firstRule = preferredRule(useInterests);
  // dietary_restrictions = diet types to follow (Vegetarian, Vegan, Low-Carb, etc.)
  // dislikedFoods        = specific foods to AVOID ("Not to my liking")
  // allergens            = user's allergens — also must be excluded from suggestions
  const userDietaryRestrictions = (Array.isArray(dietaryRestrictions) ? dietaryRestrictions : [])
    .filter((r) => String(r).toLowerCase() !== "no-restrictions");
  const dislikedFoodsRaw = Array.isArray(dislikedFoods) ? dislikedFoods : [];
  const userAllergens = (Array.isArray(allergens) ? allergens : []).map((a) => String(a).toLowerCase());
  // Combine disliked foods + allergens — both must be excluded from suggestions
  const userFoodsToAvoid = [
    ...dislikedFoodsRaw.map((f) => f.toLowerCase()),
    ...userAllergens,
  ];
  // Matched word by word; allergen categories ("milk", "soybean") are
  // matched by meaning instead (recipeAllergenConflicts).
  const dislikeTerms = dislikedFoodsRaw.map((f) => String(f).toLowerCase());
  const allergenWordTerms = wordMatchedAllergens(userAllergens);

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
  console.log("User interests:", userInterests);

  // 2. Embed ALL of the user's pantry ingredients into one query vector.
  const pantryText = ingredientNames.length > 0
    ? `Recipe ingredients: ${ingredientNames.join(", ")}. A home-cooked dish using these ingredients.`
    : "Popular home-cooked recipes, especially Filipino dishes";
  const pantryEmbedding = await getCachedEmbedding(
    pantryText,
    embeddingCacheKey(cacheKeyPrefix, ingredientNames),
  );

  // 3. Two vector searches, run in parallel and ranked by similarity to
  // the pantry: one over Filipino cuisine only (for the Filipino-first
  // dishes) and one over the WHOLE index, every cuisine (for the best
  // matches after them). Allergen/dietary safety filters are pushed into
  // both queries so unsafe recipes never enter the pool.
  const filters = {};
  if (region) filters.region = region;
  if (userAllergens.length > 0 && !showAllergenDishes) {
    filters.excludeAllergens = userAllergenFilterValues(userAllergens);
  }
  // Only tag-only diets (Low-Carb, Keto, High-Protein) filter the vector
  // query; Vegetarian, Halal, Dairy-Free… are checked on the ingredients in
  // 5b (the data has no Halal tags, so requiring them returned nothing).
  const tagDiets = tagOnlyDiets(requiredDietaryTags);
  if (tagDiets.length > 0) filters.requireDietaryTags = tagDiets;

  // Cuisine interests get their own search too ("Japanese" → every
  // Japanese dish, ranked by the pantry), so they're in the pool even when
  // the whole-index search is crowded by other cuisines.
  const interestCuisines = interestCuisineValues(userInterests).filter((c) => c !== "Filipino");
  const searchFilipinoAndAll = async (f) =>
    mergeRecipesById(
      ...(await Promise.all([
        searchRecipesPinecone(pantryEmbedding, PINECONE_MAX_TOP_K, { ...f, cuisine: "Filipino" }),
        searchRecipesPinecone(pantryEmbedding, PINECONE_MAX_TOP_K, f),
        ...(interestCuisines.length > 0
          ? [searchRecipesPinecone(pantryEmbedding, PINECONE_MAX_TOP_K, { ...f, cuisine: interestCuisines })]
          : []),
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
  const tagalogToEnglish = TAGALOG_TO_ENGLISH;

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
        canonicalIngredientName(p),
        ...Object.keys(tagalogToEnglish).filter((tag) => tagalogToEnglish[tag] === p),
      ];

      return recipeEnglishIngs.some((ri) =>
        variants.some((v) => areCanonicalIngredientsSame(ri, v)),
      );
    });

    // Missing: recipe English ingredients not covered by any pantry item
    const recipeCanonicalIngs = r.pinecone_canonical_ingredient_names.length
      ? r.pinecone_canonical_ingredient_names
      : recipeEnglishIngs.map(canonicalIngredientName);
    const missing = recipeEnglishIngs.filter((ri, index) =>
      !Array.from(pantryEnglishSet).some((p) => areCanonicalIngredientsSame(recipeCanonicalIngs[index] || ri, p)),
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
      // Which of the user's Interests this dish fits ("Japanese", "Quick & Easy Meals").
      interest_matches: useInterests ? interestMatches(r, userInterests) : [],
      food_image: r.food_image || null,
      similarity_score: parseFloat((r.similarity * 100).toFixed(1)),
      ingredients: structuredIngredients,
      instructions: Array.isArray(r.instructions) ? r.instructions : [],
      _allergens: Array.isArray(r.allergens) ? r.allergens : [],
      // Only real diet tags that the ingredients agree with (utils/dietTags.js)
      // — the data has e.g. beef dishes tagged "Vegetarian".
      _dietaryTags: verifiedDietaryTags(r.dietary_tags, [
        r.title,
        ...(Array.isArray(r.allergens) ? r.allergens : []),
        ...structuredIngredients.map((i) => i.name),
        ...recipeEnglishIngs,
      ]),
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
  // Each dish's conflicts, kept for the warnings shown on its card.
  const conflictsOf = (s) => {
    const recipeAllergens = s._allergens.map((a) => String(a).toLowerCase());
    const dbIngNames = s.ingredients.map((i) => (i.name || "").toLowerCase());
    const englishIngNames = s._englishIngs; // accurate English names from Pinecone NER
    const allTerms = [...recipeAllergens, ...dbIngNames, ...englishIngNames];
    const hits = (terms) => terms.filter((avoid) => allTerms.some((term) => hasWordOverlap(term, avoid)));
    return {
      allergens: [...new Set([...recipeAllergenConflicts(userAllergens, allTerms), ...hits(allergenWordTerms)])],
      dislikes: [...new Set(hits(dislikeTerms))],
    };
  };
  for (const s of filtered) s._conflicts = conflictsOf(s);
  if (userFoodsToAvoid.length > 0) {
    filtered = filtered.filter((s) =>
      (showAllergenDishes || s._conflicts.allergens.length === 0) &&
      (showDislikedDishes || s._conflicts.dislikes.length === 0),
    );
  }

  // 5b. Filter by dietary restrictions (utils/dietTags.js meetsDiets):
  // Vegetarian, Vegan, Halal, Dairy-Free… are checked on the ingredients
  // (pork for Halal, cheese for Dairy-Free); Low-Carb/Keto/High-Protein need
  // the recipe's own verified tag.
  if (requiredDietaryTags.length > 0) {
    filtered = filtered.filter((s) =>
      meetsDiets(requiredDietaryTags, s._dietaryTags, [
        s.name,
        ...s._allergens,
        ...s.ingredients.map((i) => i.name),
        ...s._englishIngs,
      ]),
    );
  }

  // 6. If pantry has items, keep only recipes with at least 1 matched
  // ingredient, then rank by ingredient-importance weight.
  const withMatches = rankByRelevance(
    ingredientNames.length > 0 ? filtered.filter((s) => s.match_count > 0) : filtered,
    ingredientNames.length > 0,
  );

  // Too few pantry matches: add other dishes that still fit the user's diet,
  // allergens and dislikes (pantry matches stay first). Never fall back to
  // unfiltered dishes — a Vegetarian must not get meat dishes.
  // Interests: if few dishes fit them AND use the pantry, add the closest
  // ones that fit them anyway (they show what's missing), so a "Japanese"
  // user always gets Japanese dishes.
  const interestDishesWithMatches = useInterests ? withMatches.filter(isInterestDish).length : 0;
  const interestTopUp = useInterests && interestDishesWithMatches < MIN_INTEREST_DISHES
    ? rankByRelevance(filtered.filter((s) => isInterestDish(s) && !withMatches.includes(s)), false)
        .slice(0, MIN_INTEREST_DISHES - interestDishesWithMatches)
    : [];
  const finalPool = withMatches.length >= 3
    ? uniqueSuggestionsByName([...withMatches, ...interestTopUp])
    : uniqueSuggestionsByName([
        ...withMatches,
        ...interestTopUp,
        ...rankByRelevance(filtered, ingredientNames.length > 0),
      ]);

  // Refresh: dishes not shown yet this session come first, then the ones
  // already seen, so every refresh brings new dishes while any are left.
  const unseenPool = excludeNames.size > 0
    ? finalPool.filter((s) => !excludeNames.has(s.name.toLowerCase()))
    : finalPool;
  const rankedPool = unseenPool.length > 0 && unseenPool.length < finalPool.length
    ? [...unseenPool, ...finalPool.filter((s) => excludeNames.has(s.name.toLowerCase()))]
    : finalPool;

  // Code ranking (best first), then the candidates handed to the AI: the
  // best dishes for the user's Interests (or Filipino dishes) plus the best
  // other matches from the whole index.
  const ranked = uniqueSuggestionsByName(rankedPool);
  const candidatePool = buildAiCandidates(ranked, ingredientNames, firstRule);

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
    interests: useInterests ? userInterests : [],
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
  const composed = composeFinalSuggestions(aiOrder, ranked, ingredientNames, firstRule);
  // Unseen dishes stay in front after the rules re-order the list.
  const orderedSuggestions = excludeNames.size > 0
    ? [
        ...composed.filter((s) => !excludeNames.has(s.name.toLowerCase())),
        ...composed.filter((s) => excludeNames.has(s.name.toLowerCase())),
      ]
    : composed;
  // Dishes kept despite an allergen / disliked food (Settings) go last.
  const isFlagged = (s) => s._conflicts.allergens.length > 0 || s._conflicts.dislikes.length > 0;
  const finalSuggestions = [
    ...orderedSuggestions.filter((s) => !isFlagged(s)),
    ...orderedSuggestions.filter(isFlagged),
  ];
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
  // Halal isn't tagged in the dataset, so for users who follow it each dish
  // is checked from its ingredients (no pork, blood, gelatin or alcohol —
  // utils/dietTags.js) and marked "Halal-friendly". Rules, not the AI: the
  // same dish always gets the same answer. "-friendly" because ingredients
  // can't show how the meat was slaughtered.
  const wantsHalal = requiredDietaryTags.some((t) => String(t).toLowerCase() === "halal");
  const cleanSuggestions = finalSuggestions.map(({ _allergens, _dietaryTags, _englishIngs, _conflicts, ...rest }) => ({
    ...rest,
    // Shown on the suggestion card (e.g. "Halal-friendly", "Gluten-Free").
    dietary_tags: [
      ...new Set([
        ..._dietaryTags
          .map((t) => String(t).trim())
          .filter(Boolean)
          // A raw "Halal" tag isn't shown as certified — see above.
          .filter((t) => t.toLowerCase() !== "halal"),
        ...(wantsHalal &&
        ingredientsFitDiet("Halal", [rest.name, ..._allergens, ...rest.ingredients.map((i) => i.name), ..._englishIngs])
          ? ["Halal-friendly"]
          : []),
      ]),
    ],
    // The user's allergens / disliked foods in this dish (only when they
    // chose to see such dishes) — the card shows a warning ribbon.
    allergen_warning: _conflicts.allergens.length > 0 ? _conflicts.allergens : undefined,
    disliked_warning: _conflicts.dislikes.length > 0 ? _conflicts.dislikes : undefined,
  }));

  return {
    suggestions: cleanSuggestions,
    pantryText,
    dietaryRestrictions: userDietaryRestrictions,
    foodsToAvoid: userFoodsToAvoid,
  };
}

// ─── Route ───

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
        `SELECT dietary_restrictions, food_preferences, disliked_foods, allergen_profile, interests FROM users WHERE user_id = $1`,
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
    // disliked_foods = foods to avoid ("Not to my liking"); food_preferences
    // is the older field for the same list.
    const dislikedFoodsRaw = Array.isArray(userProfile.disliked_foods) && userProfile.disliked_foods.length > 0
      ? userProfile.disliked_foods
      : (Array.isArray(userProfile.food_preferences) ? userProfile.food_preferences : []);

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

    const {
      suggestions: cleanSuggestions,
      pantryText,
      dietaryRestrictions: userDietaryRestrictions,
      foodsToAvoid: userFoodsToAvoid,
    } = await generateMealSuggestions({
      ingredientNames,
      ingredientCategoryByName,
      dietaryRestrictions: Array.isArray(userProfile.dietary_restrictions) ? userProfile.dietary_restrictions : [],
      dislikedFoods: dislikedFoodsRaw,
      allergens: Array.isArray(userProfile.allergen_profile) ? userProfile.allergen_profile : [],
      interests: Array.isArray(userProfile.interests) ? userProfile.interests : [],
      showAllergenDishes: req.body.showAllergenDishes === true,
      showDislikedDishes: req.body.showDislikedDishes === true,
      region,
      mealType,
      excludeNames,
      cacheKeyPrefix: explicitIngredientNames ? "explicit" : "pantry",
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
    // The active plan (POST /meal-plan/:id/activate). Plans saved before
    // activation was stored count as active, so older accounts still get
    // their newest plan; after "Deactivate" there is none.
    const groupResult = await query(
      `SELECT * FROM meal_plan_groups
       WHERE user_id = $1 AND COALESCE(is_active, TRUE) = TRUE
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
          error: `Your plan allows ${slotCap} dish${slotCap === 1 ? "" : "es"} per meal slot. Upgrade for more.`,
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

    // Create the group. A new plan becomes the active one (the app opens it
    // on the Schedule tab), so any other plan stops being active.
    await query(`UPDATE meal_plan_groups SET is_active = FALSE WHERE user_id = $1`, [req.user.user_id]);
    const groupResult = await query(
      `INSERT INTO meal_plan_groups (user_id, title, start_date, end_date, use_pantry, is_active)
       VALUES ($1, $2, $3, $4, $5, TRUE)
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

/**
 * Freemium's "Limited" search/browse (TIER_LIMITS.recipe_search_results):
 * only the top results of each search or browse, never past that point by
 * paging. Paid plans get the full list. Applied after the shared cache.
 */
async function capRecipeResults(userId, recipes, offset) {
  const cap = getLimits(await getUserTier(userId)).recipe_search_results;
  if (cap === Infinity) return { recipes, limited: false };
  const room = Math.max(0, cap - (parseInt(offset) || 0));
  return { recipes: recipes.slice(0, room), limited: recipes.length > room };
}

const sendBrowseResults = async (req, res, recipes) => {
  const { recipes: visible, limited } = await capRecipeResults(req.user.user_id, recipes, req.query.offset);
  if (limited) res.set("X-Results-Limited", "true");
  res.json(visible);
};

// Same seed → same order, so a page reloads the same; a new seed (pull to
// refresh) gives a new mix.
function seededShuffle(list, seedText) {
  let seed = 0;
  for (const ch of String(seedText)) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) | 0;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const truthy = (v) => v === "1" || v === "true";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /meals/profile-conflicts { recipeIds } → { conflicts: { [recipe_id]:
// { allergens, dislikes } } } — the user's allergens / disliked foods in each
// dish (only dishes that have some). Used by Assign Meals to warn on dishes
// already placed in a plan.
router.post("/profile-conflicts", async (req, res) => {
  try {
    const ids = [...new Set((Array.isArray(req.body.recipeIds) ? req.body.recipeIds : [])
      .map((id) => String(id))
      .filter((id) => UUID_RE.test(id)))].slice(0, 300);
    if (ids.length === 0) return res.json({ conflicts: {} });

    const [profile, rows] = await Promise.all([
      loadFoodProfile(req.user.user_id),
      query(
        `SELECT recipe_id, title, ingredients, allergens, dietary_tags FROM recipes WHERE recipe_id = ANY($1::uuid[])`,
        [ids],
      ),
    ]);
    const conflicts = {};
    for (const recipe of rows.rows) {
      const c = recipeProfileConflicts(recipe, profile);
      if (c.allergens.length || c.dislikes.length) {
        conflicts[recipe.recipe_id] = { allergens: c.allergens, dislikes: c.dislikes };
      }
    }
    res.json({ conflicts });
  } catch (err) {
    console.error("POST /meals/profile-conflicts error:", err);
    res.status(500).json({ error: "Failed to check dishes." });
  }
});

// GET /meals/browse — Browse recipes (meal plan selection, recipe lookups)
//   search, cuisine, region, meal_type, limit, offset
//   personalize=1  only dishes that fit the user's diet, allergens and dislikes
//   show_allergens=1 / show_disliked=1  (with personalize) keep dishes with the
//                  user's allergens / disliked foods, marked and listed last
//                  (Settings → Meal Suggestions)
//   for_you=1      (with personalize) only dishes that fit the user's Interests;
//                  header X-For-You says whether that was applied
//   seed           order of the mixed list (no search); default changes daily
router.get("/browse", async (req, res) => {
  try {
    const { search, cuisine, region, meal_type, limit = 100, offset = 0 } = req.query;
    const term = String(search ?? "").trim().toLowerCase();

    // Every approved recipe (or the search's ranked matches), cached; the
    // per-user filters below run on the cached rows.
    const rowsKey = JSON.stringify(["rows", term]);
    let rows = recipeListCache.get(rowsKey);
    if (!rows) {
      let sql = `
        SELECT recipe_id, recipe_no, title, cuisine, region, ingredients, instructions,
               cooking_time, servings, allergens, dietary_tags,
               meal_type, substitution, ner, food_image, food_category, course_type, created_at
        FROM recipes
        WHERE COALESCE(status, 'approved') = 'approved'
      `;
      const params = [];
      let orderBy = "title ASC";
      // Search ranks by relevance (exact → starts with → word starts with →
      // contains). 1–2 letter queries only match at the start of a word, so
      // "a" doesn't return nearly every recipe.
      if (term) {
        const escapedRe = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const escapedLike = term.replace(/[\\%_]/g, "\\$&");
        // Spelling-tolerant too: "letson" finds "Lechon" (utils/foodSearch.js).
        const fuzzy = foodSearchPattern(term);
        sql += ` AND (LOWER(title) ~ $1 OR ($5::text IS NOT NULL AND ${foodSearchKeySql("title")} ~ $5))`;
        params.push(term.length < 3 ? `(^|[^a-z0-9])${escapedRe}` : escapedRe);
        orderBy = `CASE
            WHEN LOWER(title) = $2 THEN 0
            WHEN LOWER(title) LIKE $3 THEN 1
            WHEN LOWER(title) ~ $4 THEN 2
            ELSE 3
          END, title ASC`;
        params.push(term, `${escapedLike}%`, `(^|[^a-z0-9])${escapedRe}`, fuzzy);
      }
      rows = (await query(`${sql} ORDER BY ${orderBy}`, params)).rows;
      recipeListCache.set(rowsKey, rows);
    }

    let list = rows;
    if (cuisine) {
      const wanted = String(cuisine).toLowerCase();
      list = list.filter((r) => normalizedCuisine(r.cuisine, r.region).toLowerCase() === wanted);
    }
    if (region) {
      const wanted = String(region).toLowerCase();
      list = list.filter((r) => String(r.region ?? "").toLowerCase() === wanted);
    }
    // Breakfast/Lunch/Dinner/Snack: dishes tagged for that meal ("All Day"
    // and "Brunch" count, see utils/mealTypes.js). Custom slot names don't filter.
    if (meal_type && isStandardMealType(meal_type)) {
      list = list.filter((r) => recipeSupportsMealType(r, meal_type));
    }

    // Recipes that fit the user's Interests (personalize only).
    let forYouIds = new Set();
    // recipe_id → the user's allergens / disliked foods in it (shown dishes only).
    const conflictsById = new Map();
    if (truthy(req.query.personalize)) {
      const profile = await loadFoodProfile(req.user.user_id);
      const showAllergens = truthy(req.query.show_allergens);
      const showDisliked = truthy(req.query.show_disliked);
      list = list.filter((r) => {
        const c = recipeProfileConflicts(r, profile);
        if (!c.dietOk) return false;
        if (c.allergens.length && !showAllergens) return false;
        if (c.dislikes.length && !showDisliked) return false;
        if (c.allergens.length || c.dislikes.length) conflictsById.set(r.recipe_id, c);
        return true;
      });
      if (hasMatchableInterests(profile.interests)) {
        forYouIds = new Set(
          list.filter((r) => interestMatches(r, profile.interests).length > 0).map((r) => r.recipe_id),
        );
      }
      let forYouApplied = false;
      if (truthy(req.query.for_you) && forYouIds.size > 0) {
        list = list.filter((r) => forYouIds.has(r.recipe_id));
        forYouApplied = true;
      }
      res.set("X-For-You", forYouApplied ? "true" : "false");
    }

    // No search: a mix of every cuisine (the old alphabetical order filled
    // the first page with Algerian and American dishes) — with the dishes
    // that fit the user's Interests first, so they lead every meal plan list.
    if (!term) {
      const seed = String(req.query.seed || new Date().toISOString().slice(0, 10));
      list = seededShuffle(list, seed);
      if (forYouIds.size > 0) {
        list = [...list.filter((r) => forYouIds.has(r.recipe_id)), ...list.filter((r) => !forYouIds.has(r.recipe_id))];
      }
    }
    // Dishes kept despite an allergen / disliked food go last.
    if (conflictsById.size > 0) {
      list = [...list.filter((r) => !conflictsById.has(r.recipe_id)), ...list.filter((r) => conflictsById.has(r.recipe_id))];
    }

    const start = Math.max(0, parseInt(offset, 10) || 0);
    const count = Math.max(1, Math.min(1000, parseInt(limit, 10) || 100));
    const recipes = list.slice(start, start + count).map((r) => {
      const timeMatch = r.cooking_time?.match(/(\d+)/);
      const totalMinutes = timeMatch ? parseInt(timeMatch[1]) : 30;
      const cuisineName = normalizedCuisine(r.cuisine, r.region) || r.cuisine;

      return {
        id: r.recipe_id,
        recipeNo: r.recipe_no,
        title: r.title,
        description: `${r.region || "Filipino"} ${cuisineName || ""} dish`,
        ingredients: normalizeIngredients(r.ingredients).map(({ name, amount, unit }) => ({ name, amount, unit })),
        instructions: Array.isArray(r.instructions) ? r.instructions : [],
        prepTime: Math.floor(totalMinutes * 0.3),
        cookTime: Math.floor(totalMinutes * 0.7),
        servings: parseInt(r.servings) || 4,
        cuisine: cuisineName,
        region: r.region,
        tags: [...(r.dietary_tags || []), cuisineName, r.region].filter(Boolean),
        food_image: r.food_image || null,
        food_category: r.food_category || [],
        course_type: r.course_type || [],
        mealType: r.meal_type || [],
        cookingTime: r.cooking_time,
        createdAt: r.created_at,
        // Fits the user's Interests (personalize only) — the app keeps these first.
        forYou: forYouIds.has(r.recipe_id),
        // The user's allergens / disliked foods in it — the card shows a warning ribbon.
        allergenWarning: conflictsById.get(r.recipe_id)?.allergens || [],
        dislikedWarning: conflictsById.get(r.recipe_id)?.dislikes || [],
      };
    });

    await sendBrowseResults(req, res, recipes);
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
 * Checks TIER_LIMITS.cooking_instruction_recipes (unlimited on every plan
 * today) and records the recipe for cooking feedback.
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
        error: `Your plan can view cooking instructions for up to ${check.cap} recipes. Upgrade to cook unlimited recipes.`,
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
