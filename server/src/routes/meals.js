import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import { Pinecone } from "@pinecone-database/pinecone";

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

async function searchRecipesPinecone(embedding, limit = 15, filters = {}) {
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

  // Only add filter if we have conditions
  if (Object.keys(pineconeFilter).length > 0) {
    queryOptions.filter = pineconeFilter;
  }

  const queryResponse = await pineconeIndex.query(queryOptions);

  // DEBUG: Log what Pinecone returned
  console.log(
    "Pinecone returned:",
    queryResponse.matches.map((m) => ({
      title: m.metadata?.title,
      score: m.score?.toFixed(3),
      ingredients: m.metadata?.ingredient_names?.slice(0, 100),
    })),
  );

  // Extract recipe IDs (UUIDs) from Pinecone results
  // Handle both formats: "recipe-uuid" (old) and "uuid" (new)
  const recipeIds = queryResponse.matches.map((match) =>
    match.id.startsWith("recipe-") ? match.id.replace("recipe-", "") : match.id,
  );

  if (recipeIds.length === 0) {
    return [];
  }

  // Fetch full recipe data from Neon DB
  const placeholders = recipeIds.map((_, i) => `$${i + 1}`).join(",");
  const result = await query(
    `SELECT
       recipe_id, title, cuisine, region, ingredients, instructions,
       cooking_time, servings, allergens, dietary_tags,
       difficulty, meal_type, substitution, recipe_json, image_url
     FROM recipes
     WHERE recipe_id IN (${placeholders})`,
    recipeIds,
  );

  // Create a map for easy lookup
  const recipeMap = new Map(result.rows.map((r) => [r.recipe_id, r]));

  // Return recipes in the order Pinecone ranked them, with similarity scores
  return queryResponse.matches
    .map((match) => {
      // Handle both formats: "recipe-uuid" (old) and "uuid" (new)
      const recipeId = match.id.startsWith("recipe-")
        ? match.id.replace("recipe-", "")
        : match.id;
      const recipe = recipeMap.get(recipeId);
      if (!recipe) return null;
      return {
        ...recipe,
        similarity: match.score, // Pinecone returns cosine similarity directly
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

// ─── Route ───ok this is route ok ok ok ahahahaha

// POST /meals/suggest — RAG-powered meal suggestions (DB-verified, no hallucinations)
router.post("/suggest", async (req, res) => {
  try {
    const { region, difficulty } = req.body;

    // 1. Fetch the user's pantry ingredients
    const pantryResult = await query(
      `SELECT i.name_en
       FROM user_pantry up
       JOIN ingredients i ON i.ingredient_id = up.ingredient_id
       WHERE up.user_id = $1`,
      [req.user.user_id],
    );

    const ingredientNames = pantryResult.rows.map((r) => r.name_en);

    if (ingredientNames.length === 0) {
      return res.status(400).json({
        error: "Your pantry is empty. Add some ingredients first.",
      });
    }

    console.log("User pantry ingredients:", ingredientNames);

    // 2. Embed the user's pantry ingredients
    const pantryText = `Filipino recipe with these main ingredients: ${ingredientNames.join(" and ")}`;
    const pantryEmbedding = await getEmbedding(pantryText);

    // 3. Vector search Pinecone — ONLY Filipino cuisine
    const filters = { cuisine: "Filipino" };
    if (region) filters.region = region;
    if (difficulty) filters.difficulty = difficulty;

    const matchedRecipes = await searchRecipesPinecone(
      pantryEmbedding,
      15,
      filters,
    );

    console.log(`Pinecone returned ${matchedRecipes.length} Filipino recipes`);

    // 4. Build suggestions DIRECTLY from DB data — no AI hallucination possible
    const pantryLower = ingredientNames.map((n) => n.toLowerCase());

    const suggestions = matchedRecipes.map((r) => {
      const recipeIngs = Array.isArray(r.ingredients)
        ? r.ingredients.map((ing) =>
            typeof ing === "object" ? ing.name || String(ing) : String(ing),
          )
        : [];
      const recipeIngsLower = recipeIngs.map((n) => n.toLowerCase());

      // Match pantry items against recipe ingredients
      const matched = ingredientNames.filter((pantryItem) =>
        recipeIngsLower.some(
          (ri) =>
            ri.includes(pantryItem.toLowerCase()) ||
            pantryItem.toLowerCase().includes(ri),
        ),
      );

      const missing = recipeIngs.filter(
        (ri) =>
          !pantryLower.some(
            (p) =>
              ri.toLowerCase().includes(p) || p.includes(ri.toLowerCase()),
          ),
      );

      const recipeJson = r.recipe_json || {};

      return {
        name: r.title,
        description: `A ${r.difficulty || "classic"} ${r.region || "Filipino"} dish (${r.cooking_time || "varies"}).`,
        matched_ingredients: matched,
        missing_ingredients: missing,
        difficulty: r.difficulty || "Medium",
        cooking_time: r.cooking_time || "30-45 minutes",
        region: r.region || "Filipino",
        match_count: matched.length,
        image_url: r.image_url || recipeJson.image || recipeJson.food_image || null,
        full_recipe: recipeJson,
        similarity_score: parseFloat((r.similarity * 100).toFixed(1)),
      };
    });

    // 5. Filter out recipes with ZERO matched ingredients
    const withMatches = suggestions.filter((s) => s.match_count > 0);

    // 6. Sort by most matched ingredients, then by similarity score
    withMatches.sort((a, b) => {
      if (b.match_count !== a.match_count) return b.match_count - a.match_count;
      return (b.similarity_score || 0) - (a.similarity_score || 0);
    });

    const finalSuggestions = withMatches.slice(0, 6);

    // 7. (Optional) Use AI only for better descriptions — but recipe list is locked
    try {
      const recipeNames = finalSuggestions.map((s) => `"${s.name}" (${s.region}, ${s.cooking_time})`).join(", ");
      const descPrompt = `Write a short 1-2 sentence appetizing Filipino food description for each of these recipes: ${recipeNames}. Return JSON array: [{"name":"exact title","description":"your description"}]. Only JSON, no markdown.`;

      const aiResponse = await callMistralAgent(descPrompt);
      const jsonMatch = aiResponse.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const descriptions = JSON.parse(jsonMatch[0]);
        // Merge AI descriptions into our DB-verified suggestions
        for (const desc of descriptions) {
          const match = finalSuggestions.find(
            (s) => s.name.toLowerCase() === desc.name?.toLowerCase(),
          );
          if (match && desc.description) {
            match.description = desc.description;
          }
        }
      }
    } catch (descErr) {
      // AI description failed — keep the default descriptions, no big deal
      console.log("AI description enhancement skipped:", descErr.message);
    }

    console.log(
      "Final suggestions (all DB-verified):",
      finalSuggestions.map((s) => ({
        name: s.name,
        region: s.region,
        score: s.similarity_score,
        matched: s.match_count,
        image_url: s.image_url || "NULL",
      })),
    );

    res.json({ suggestions: finalSuggestions });
  } catch (err) {
    console.error("POST /meals/suggest error:", err);
    res.status(500).json({ error: "Failed to generate meal suggestions." });
  }
});

// GET /meals/filters — Get available filter options (regions, difficulties, cuisines)
router.get("/filters", async (req, res) => {
  try {
    const result = await query(`
      SELECT
        ARRAY_AGG(DISTINCT region) FILTER (WHERE region IS NOT NULL) AS regions,
        ARRAY_AGG(DISTINCT difficulty) FILTER (WHERE difficulty IS NOT NULL) AS difficulties,
        ARRAY_AGG(DISTINCT cuisine) FILTER (WHERE cuisine IS NOT NULL) AS cuisines
      FROM recipes
    `);

    const filters = result.rows[0] || {};

    res.json({
      regions: filters.regions || [],
      difficulties: filters.difficulties || [],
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
    const { search, cuisine, region, difficulty, meal_type, limit = 50, offset = 0 } = req.query;

    let sql = `
      SELECT recipe_id, title, cuisine, region, ingredients, instructions,
             cooking_time, servings, allergens, dietary_tags,
             difficulty, meal_type, recipe_json, image_url, created_at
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

    if (difficulty) {
      sql += ` AND LOWER(difficulty) = $${paramIndex}`;
      params.push(difficulty.toLowerCase());
      paramIndex++;
    }

    if (meal_type) {
      sql += ` AND meal_type @> $${paramIndex}::jsonb`;
      params.push(JSON.stringify([meal_type]));
      paramIndex++;
    }

    sql += ` ORDER BY created_at DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(parseInt(limit), parseInt(offset));

    const result = await query(sql, params);

    // Transform to a consistent shape for the mobile app
    const recipes = result.rows.map((r) => {
      const json = r.recipe_json || {};
      const ingList = Array.isArray(r.ingredients)
        ? r.ingredients
        : [];
      // Parse cooking_time string to minutes
      const timeMatch = r.cooking_time?.match(/(\d+)/);
      const totalMinutes = timeMatch ? parseInt(timeMatch[1]) : 30;

      return {
        id: r.recipe_id,
        title: r.title,
        description: json.description || `${r.region || "Filipino"} ${r.cuisine || ""} dish`,
        ingredients: ingList.map((ing) =>
          typeof ing === "object"
            ? { name: ing.name || ing, amount: ing.amount || 1, unit: ing.unit || "pc" }
            : { name: ing, amount: 1, unit: "pc" }
        ),
        instructions: Array.isArray(r.instructions) ? r.instructions : [],
        prepTime: Math.floor(totalMinutes * 0.3),
        cookTime: Math.floor(totalMinutes * 0.7),
        servings: parseInt(r.servings) || 4,
        difficulty: r.difficulty || "medium",
        cuisine: r.cuisine,
        region: r.region,
        tags: [
          ...(r.dietary_tags || []),
          r.cuisine,
          r.region,
          r.difficulty,
        ].filter(Boolean),
        image: r.image_url || json.image || json.food_image || null,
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

export default router;
