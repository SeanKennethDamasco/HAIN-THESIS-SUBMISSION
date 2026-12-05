/**
 * RAG for Ino: when the user asks Ino what to cook, or about a dish, Ino
 * answers from HAIN's own recipe library instead of from general knowledge.
 *
 * Same building blocks as AI meal suggestions (routes/meals.js): the message
 * (plus the pantry, when the question is about what they have) is embedded
 * with Mistral, Pinecone finds similar recipes with the user's allergens and
 * diet pushed into the query, the rows are read from Postgres and re-checked
 * for allergens / disliked foods / diet, and pantry matches are worked out.
 * The top results go into Ino's instructions as the only dishes it may
 * suggest, and back to the app as tappable recipe cards.
 *
 * Returns null when the message isn't about choosing or cooking a dish, so
 * small talk ("hi", "salamat") costs nothing extra.
 */
import { query } from "../../db.js";
import {
  embeddingCacheKey,
  getCachedEmbedding,
  searchRecipesPinecone,
} from "./recipeSearch.js";
import {
  recipeAllergenConflicts,
  userAllergenFilterValues,
  wordMatchedAllergens,
} from "../utils/allergens.js";
import { hasWordOverlap } from "../utils/ingredientMatch.js";
import { areCanonicalIngredientsSame, normalizeIngredients } from "../utils/recipeIngredients.js";
import { meetsDiets, tagOnlyDiets } from "../utils/dietTags.js";
import { formatCookingTimeDisplay } from "../utils/recipeFormat.js";

const MAX_RECIPES = 4;

/**
 * When HAIN's library has nothing that fits, Ino answers from its own
 * cooking knowledge — Filipino dishes first, other cuisines only if no
 * Filipino dish fits — and starts the reply with KNOWLEDGE_TAG so the server
 * knows (routes/ino.js strips it, drops the HAIN recipe cards and tells the
 * app the answer isn't from HAIN's recipes).
 */
export const KNOWLEDGE_TAG = "[K]";
const KNOWLEDGE_RULES =
  `Say briefly that HAIN doesn't have that recipe yet, then answer from your own cooking knowledge — don't tell them to look it up elsewhere. ` +
  `If they asked for a specific dish: give its key ingredients and the main cooking steps, short. ` +
  `If they asked what to cook: suggest the best-known, highest-quality dishes — Filipino dishes first; only if no Filipino dish fits the request, dishes from other countries — and prefer ones that use what they have. ` +
  `Still follow their allergies, diet and disliked foods strictly. ` +
  `Never present these as HAIN recipes. Start that reply with ${"[K]"} (it's removed before the user sees it).`;

// "What should I cook?", "anong ulam?", "recipe for adobo", "paano lutuin…"
const RECIPE_INTENT =
  /\b(cook|cooking|recipe|recipes|dish|dishes|meal|meals|eat|dinner|lunch|breakfast|snack|merienda|meryenda|ulam|ulamin|luto|lutuin|lulutuin|iluluto|magluto|kakainin|kain|almusal|tanghalian|hapunan|hapunan|suggest|recommend|idea|ideas|make|gawin)\b/i;
// The answer should use what they already have.
const PANTRY_INTENT =
  /\b(have|pantry|fridge|ref|ref|meron|mayroon|natira|left\s?over|leftovers|with\s+what|today|ngayon|available|ingredients?\s+i)\b/i;

const asList = (value) => {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
};

const DIET_TAGS = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  pescatarian: "Pescatarian",
  halal: "Halal",
  "gluten-free": "Gluten-Free",
  "dairy-free": "Dairy-Free",
  "soy-free": "Soy-Free",
  "low-carb": "Low-Carb",
};

export async function findRecipesForIno({ userId, message }) {
  const text = String(message ?? "").trim();
  if (text.length < 3 || !RECIPE_INTENT.test(text)) return null;

  const [profileResult, pantryResult] = await Promise.all([
    query(
      `SELECT allergen_profile, dietary_restrictions, disliked_foods, food_preferences FROM users WHERE user_id = $1`,
      [userId],
    ),
    query(
      `SELECT DISTINCT i.name_en
       FROM user_pantry up JOIN ingredients i ON i.ingredient_id = up.ingredient_id
       WHERE up.user_id = $1`,
      [userId],
    ),
  ]);
  const profile = profileResult.rows[0] || {};
  const allergens = asList(profile.allergen_profile).map((a) => a.toLowerCase());
  const dislikes = (asList(profile.disliked_foods).length ? asList(profile.disliked_foods) : asList(profile.food_preferences))
    .map((d) => d.toLowerCase());
  const requiredDiet = asList(profile.dietary_restrictions)
    .map((d) => DIET_TAGS[d.toLowerCase()])
    .filter(Boolean);
  const pantry = pantryResult.rows.map((r) => r.name_en).filter(Boolean);
  const usePantry = pantry.length > 0 && (PANTRY_INTENT.test(text) || !/\b(recipe|paano|how)\b/i.test(text));

  // 1. Embed the question (plus the pantry when it's about what they have).
  const queryText = usePantry ? `${text}. Ingredients I have: ${pantry.join(", ")}.` : text;
  const embedding = await getCachedEmbedding(
    `Recipe search: ${queryText}`,
    embeddingCacheKey("ino", [queryText]),
  );

  // 2. Retrieve, with allergens and diet filtered inside the vector query.
  const filters = {};
  if (allergens.length) filters.excludeAllergens = userAllergenFilterValues(allergens);
  // Only tag-only diets (Low-Carb…) go in the vector filter; the rest
  // (Vegetarian, Halal…) are checked on the ingredients below — the data
  // lacks those tags, so filtering by them returned nothing.
  const tagDiets = tagOnlyDiets(requiredDiet);
  if (tagDiets.length) filters.requireDietaryTags = tagDiets;
  const topK = requiredDiet.length ? 48 : 24;
  let rows = await searchRecipesPinecone(embedding, topK, filters);
  if (rows.length === 0 && Object.keys(filters).length) rows = await searchRecipesPinecone(embedding, topK, {});

  // 3. Re-check each recipe on its database row (defense in depth).
  const avoidWords = [...dislikes, ...wordMatchedAllergens(allergens)];
  const safe = rows.filter((r) => {
    const names = normalizeIngredients(r.ingredients).map((i) => i.name);
    const terms = [...asList(r.allergens), ...names, ...(r.pinecone_ingredient_names || [])].map((t) => String(t).toLowerCase());
    if (recipeAllergenConflicts(allergens, terms).length) return false;
    if (avoidWords.some((avoid) => terms.some((t) => hasWordOverlap(t, avoid)))) return false;
    if (requiredDiet.length) {
      if (!meetsDiets(requiredDiet, asList(r.dietary_tags), [r.title, ...terms])) return false;
    }
    return true;
  });

  // 4. Pantry matches, then rank: most pantry items first when that's the
  //    question, otherwise vector similarity (already the order).
  const recipes = safe.map((r) => {
    const english = (r.pinecone_ingredient_names || []).map((n) => String(n).toLowerCase());
    const names = english.length ? english : normalizeIngredients(r.ingredients).map((i) => String(i.name).toLowerCase());
    const have = pantry.filter((p) => names.some((n) => areCanonicalIngredientsSame(n, p.toLowerCase())));
    const missing = names.filter((n) => !pantry.some((p) => areCanonicalIngredientsSame(n, p.toLowerCase())));
    return {
      recipe_id: r.recipe_id,
      name: r.title,
      cuisine: r.cuisine || null,
      region: r.region || null,
      food_image: r.food_image || null,
      cooking_time: formatCookingTimeDisplay(r.cooking_time || ""),
      servings: parseInt(r.servings) || 4,
      have,
      missing: missing.slice(0, 10),
      steps: Array.isArray(r.instructions) ? r.instructions : [],
      ingredients: normalizeIngredients(r.ingredients).map(({ name, amount, unit }) => ({ name, amount, unit })),
    };
  });
  if (usePantry) recipes.sort((a, b) => b.have.length - a.have.length);
  const top = recipes.slice(0, MAX_RECIPES);
  if (top.length === 0) {
    return {
      recipes: [],
      contextText:
        "\nHAIN recipe library: no recipe in HAIN's library fits this request and the user's restrictions." +
        `\n${KNOWLEDGE_RULES}`,
    };
  }

  // 5. What Ino is told. The first recipe also gets its steps, so "how do I
  //    cook X" is answered from HAIN's own recipe.
  const lines = top.map((r, i) => {
    const uses = r.have.length ? ` | uses from their pantry: ${r.have.join(", ")}` : "";
    const needs = r.missing.length ? ` | they'd still need: ${r.missing.slice(0, 6).join(", ")}` : "";
    return `${i + 1}. ${r.name} (${[r.cuisine, r.cooking_time].filter(Boolean).join(", ")})${uses}${needs}`;
  });
  const first = top[0];
  const firstSteps = first.steps.slice(0, 8).map((s, i) => `${i + 1}) ${String(s).slice(0, 220)}`).join(" ");
  const contextText =
    `\nHAIN recipe library — real recipes from the app that fit this user (already checked for their allergens, dislikes and diet):\n${lines.join("\n")}` +
    (firstSteps ? `\nSteps of "${first.name}" from HAIN: ${firstSteps}` : "") +
    `\nHow to answer:` +
    `\n- If dishes in this list fit what they asked, suggest ONLY from the list, by exact name (Filipino ones first), and mention what they'd still need. If they ask how to cook one of these, follow HAIN's steps.` +
    `\n- If NONE of them fit (e.g. they asked for a dish that isn't in this list, or these don't match the request), don't force them. ${KNOWLEDGE_RULES}`;

  // The app shows these as cards under Ino's reply.
  return {
    recipes: top.map(({ steps: _steps, ...card }) => card),
    contextText,
  };
}
