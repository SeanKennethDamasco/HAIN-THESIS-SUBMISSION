import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";

const router = Router();

router.use(authMiddleware);

// ─── Configuration ───
const HF_TOKEN = process.env.HF_TOKEN;
const HF_MODEL = process.env.HF_MODEL || "alwayslate22/hain-recipe-model";

// ─── Helpers ───

/**
 * Generate embedding using HuggingFace Inference API
 * Uses sentence-transformers (same as your training)
 */
async function getEmbedding(text) {
  const res = await fetch(
    "https://router.huggingface.co/hf-inference/pipeline/feature-extraction/sentence-transformers/all-MiniLM-L6-v2",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${HF_TOKEN}`,
      },
      body: JSON.stringify({
        inputs: text,
        options: { wait_for_model: true },
      }),
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`HuggingFace embeddings error ${res.status}: ${err}`);
  }

  const data = await res.json();
  // Returns [[...384 floats...]] - get first embedding
  return Array.isArray(data[0]) ? data[0] : data;
}

/**
 * Search recipes using pgvector (recipe_embeddings table - 384 dimensions)
 */
async function searchRecipes(embedding, limit = 15) {
  const embeddingStr = `[${embedding.join(",")}]`;
  const result = await query(
    `SELECT
       id, title, cuisine, region, search_text, full_recipe,
       1 - (embedding <=> $1::vector) AS similarity
     FROM recipe_embeddings
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    [embeddingStr, limit]
  );
  return result.rows;
}

/**
 * Call your fine-tuned HAIN model on HuggingFace
 */
async function callHainModel(prompt, maxTokens = 1024) {
  const formattedPrompt = `<s>[INST] ${prompt} [/INST]`;

  const res = await fetch(
    `https://router.huggingface.co/hf-inference/models/${HF_MODEL}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${HF_TOKEN}`,
      },
      body: JSON.stringify({
        inputs: formattedPrompt,
        parameters: {
          max_new_tokens: maxTokens,
          temperature: 0.7,
          top_p: 0.9,
          return_full_text: false,
          do_sample: true,
        },
        options: { wait_for_model: true },
      }),
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`HAIN model error ${res.status}: ${err}`);
  }

  const data = await res.json();

  if (Array.isArray(data) && data.length > 0) {
    return data[0].generated_text || "";
  }

  return data.generated_text || "";
}

// ─── Routes ───

/**
 * POST /meals/suggest
 * RAG-powered meal suggestions using YOUR fine-tuned HAIN model
 */
router.post("/suggest", async (req, res) => {
  try {
    // 1. Fetch the user's pantry ingredients
    const pantryResult = await query(
      `SELECT i.name_en
       FROM user_pantry up
       JOIN ingredients i ON i.ingredient_id = up.ingredient_id
       WHERE up.user_id = $1`,
      [req.user.user_id]
    );

    const ingredientNames = pantryResult.rows.map((r) => r.name_en);

    if (ingredientNames.length === 0) {
      return res.status(400).json({
        error: "Your pantry is empty. Add some ingredients first.",
      });
    }

    console.log("User pantry ingredients:", ingredientNames);

    // 2. Generate embedding for pantry ingredients
    const pantryText = `Filipino recipe with these ingredients: ${ingredientNames.join(", ")}`;
    const pantryEmbedding = await getEmbedding(pantryText);

    // 3. Vector search using pgvector (recipe_embeddings table)
    const matchedRecipes = await searchRecipes(pantryEmbedding, 15);

    console.log(`Found ${matchedRecipes.length} matching recipes from pgvector`);

    // 4. Build context for HAIN model
    const recipeContext = matchedRecipes
      .map((r, i) => {
        const recipe = r.full_recipe || {};
        const ingNames = recipe.ingredients
          ? recipe.ingredients.map((ing) => ing.name || ing).join(", ")
          : "N/A";
        const simPct = ((r.similarity || 0) * 100).toFixed(1);

        return `${i + 1}. ${r.title} (${simPct}% match)
   Region: ${r.region || recipe.region || "Filipino"}
   Ingredients: ${ingNames}
   Difficulty: ${recipe.difficulty || "N/A"}
   Cooking time: ${recipe.cooking_time || "N/A"}`;
      })
      .join("\n\n");

    // 5. Create prompt for HAIN model
    const hainPrompt = `I have these ingredients in my pantry:
${ingredientNames.map((ing, i) => `- ${ing}`).join("\n")}

Here are Filipino recipes from the database:

${recipeContext}

Based on my pantry ingredients, suggest the best Filipino dishes I can cook.
For each suggestion, tell me which of my ingredients are used and what I'm missing.

Return as JSON array:
[
  {
    "name": "recipe title",
    "description": "brief description",
    "matched_ingredients": ["ingredients from my pantry that are used"],
    "missing_ingredients": ["ingredients I need to buy"],
    "difficulty": "Easy/Medium/Hard",
    "cooking_time": "time",
    "region": "Filipino region"
  }
]

Prioritize recipes that use MORE of my pantry ingredients. Return only JSON.`;

    // 6. Call HAIN model
    let suggestions = [];

    try {
      const hainResponse = await callHainModel(hainPrompt);
      console.log("HAIN model raw response:", hainResponse);

      // Parse JSON from response
      let jsonStr = hainResponse;
      const jsonMatch = hainResponse.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        jsonStr = jsonMatch[0];
      }

      suggestions = JSON.parse(jsonStr);

      // Validate matched ingredients against actual pantry
      const pantryLower = ingredientNames.map((n) => n.toLowerCase());

      suggestions = suggestions.map((s) => {
        const validMatched = (s.matched_ingredients || []).filter((ing) => {
          const ingLower = ing.toLowerCase();
          return pantryLower.some(
            (p) => p.includes(ingLower) || ingLower.includes(p)
          );
        });

        return {
          ...s,
          matched_ingredients: validMatched,
          match_count: validMatched.length,
        };
      });

      // Sort by match count
      suggestions.sort((a, b) => (b.match_count || 0) - (a.match_count || 0));

    } catch (parseErr) {
      console.error("Failed to parse HAIN response, using fallback:", parseErr);

      // Fallback: build suggestions from DB results
      suggestions = matchedRecipes.map((r) => {
        const recipe = r.full_recipe || {};
        const recipeIngNames = recipe.ingredients
          ? recipe.ingredients.map((ing) => (ing.name || ing).toLowerCase())
          : [];
        const pantryLower = ingredientNames.map((n) => n.toLowerCase());

        const matched = ingredientNames.filter((p) =>
          recipeIngNames.some(
            (ri) => ri.includes(p.toLowerCase()) || p.toLowerCase().includes(ri)
          )
        );

        const missing = recipe.ingredients
          ? recipe.ingredients
              .map((ing) => ing.name || ing)
              .filter(
                (ri) =>
                  !pantryLower.some(
                    (p) =>
                      ri.toLowerCase().includes(p) || p.includes(ri.toLowerCase())
                  )
              )
              .slice(0, 5)
          : [];

        return {
          name: r.title,
          description: `A ${recipe.difficulty || "classic"} ${r.region || "Filipino"} dish.`,
          matched_ingredients: matched,
          missing_ingredients: missing,
          difficulty: recipe.difficulty || "Medium",
          cooking_time: recipe.cooking_time || "30-45 minutes",
          region: r.region || recipe.region || "Filipino",
          match_count: matched.length,
        };
      });

      suggestions.sort((a, b) => b.match_count - a.match_count);
      suggestions = suggestions.slice(0, 6);
    }

    // 7. Enrich with full recipe data
    const enriched = suggestions.map((s) => {
      const dbRecipe = matchedRecipes.find(
        (r) => r.title.toLowerCase() === s.name.toLowerCase()
      );

      return {
        ...s,
        full_recipe: dbRecipe?.full_recipe || null,
        similarity_score: dbRecipe
          ? parseFloat(((dbRecipe.similarity || 0) * 100).toFixed(1))
          : null,
      };
    });

    // 8. Final sort and limit
    enriched.sort(
      (a, b) =>
        (b.matched_ingredients?.length || 0) - (a.matched_ingredients?.length || 0)
    );

    const finalSuggestions = enriched.slice(0, 6);

    console.log(
      "Final suggestions:",
      finalSuggestions.map((s) => ({
        name: s.name,
        matched: s.matched_ingredients,
        count: s.matched_ingredients?.length,
      }))
    );

    res.json({ suggestions: finalSuggestions });

  } catch (err) {
    console.error("POST /meals/suggest error:", err);
    res.status(500).json({ error: "Failed to generate meal suggestions." });
  }
});

/**
 * POST /meals/recipe
 * Get a specific recipe by name
 */
router.post("/recipe", async (req, res) => {
  try {
    const { recipeName } = req.body;

    if (!recipeName) {
      return res.status(400).json({ error: "Recipe name is required." });
    }

    // Try to find in database first
    const dbResult = await query(
      `SELECT title, full_recipe, region, cuisine
       FROM recipe_embeddings
       WHERE LOWER(title) LIKE LOWER($1)
       LIMIT 1`,
      [`%${recipeName}%`]
    );

    if (dbResult.rows.length > 0) {
      return res.json({
        source: "database",
        recipe: dbResult.rows[0].full_recipe,
      });
    }

    // Not in database, generate using HAIN model
    const hainResponse = await callHainModel(
      `Give me the full JSON recipe for: ${recipeName} (Filipino).`,
      1500
    );

    try {
      const recipe = JSON.parse(hainResponse);
      return res.json({
        source: "hain_model",
        recipe: recipe,
      });
    } catch {
      return res.json({
        source: "hain_model",
        raw_response: hainResponse,
      });
    }

  } catch (err) {
    console.error("POST /meals/recipe error:", err);
    res.status(500).json({ error: "Failed to get recipe." });
  }
});

/**
 * POST /meals/search
 * Search recipes using semantic similarity
 */
router.post("/search", async (req, res) => {
  try {
    const { searchQuery, limit = 10 } = req.body;

    if (!searchQuery) {
      return res.status(400).json({ error: "Search query is required." });
    }

    const queryEmbedding = await getEmbedding(searchQuery);
    const results = await searchRecipes(queryEmbedding, limit);

    const formattedResults = results.map((r) => ({
      title: r.title,
      region: r.region,
      cuisine: r.cuisine,
      similarity: parseFloat(((r.similarity || 0) * 100).toFixed(1)),
      recipe: r.full_recipe,
    }));

    res.json({ results: formattedResults });

  } catch (err) {
    console.error("POST /meals/search error:", err);
    res.status(500).json({ error: "Search failed." });
  }
});

/**
 * GET /meals/health
 * Check if HAIN model and embeddings are working
 */
router.get("/health", async (req, res) => {
  const status = {
    hain_model: false,
    embeddings: false,
    database: false,
  };

  try {
    await callHainModel("Hello", 10);
    status.hain_model = true;
  } catch (err) {
    status.hain_model_error = err.message;
  }

  try {
    await getEmbedding("test");
    status.embeddings = true;
  } catch (err) {
    status.embeddings_error = err.message;
  }

  try {
    const result = await query("SELECT COUNT(*) FROM recipe_embeddings");
    status.database = true;
    status.recipe_count = parseInt(result.rows[0].count);
  } catch (err) {
    status.database_error = err.message;
  }

  const allHealthy = status.hain_model && status.embeddings && status.database;

  res.status(allHealthy ? 200 : 503).json({
    healthy: allHealthy,
    model: HF_MODEL,
    ...status,
  });
});

export default router;
